import { z } from "zod";
import { resolveLink } from "@/lib/contributor";
import { fail, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";

const Body = z.object({ comment: z.string().max(1000).optional(), remove: z.boolean().optional() });

/** Add a comment, or set a take aside (kept, never deleted, so nothing is lost). */
export async function PATCH(req: Request, { params }: { params: Promise<{ token: string; mediaId: string }> }) {
  const p = await params;
  const ctx = await resolveLink(p.token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  const b = Body.safeParse(await req.json().catch(() => ({})));
  if (!b.success) return fail("Not understood.");
  const sb = adminClient();
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (b.data.comment !== undefined) patch.comment = b.data.comment;
  if (b.data.remove) patch.status = "replaced";
  const { data } = await sb.from("media").update(patch).eq("id", p.mediaId).eq("story_id", ctx.storyId).select("id").maybeSingle();
  if (!data) return fail("Upload not found.", 404);
  return json({ ok: true });
}
