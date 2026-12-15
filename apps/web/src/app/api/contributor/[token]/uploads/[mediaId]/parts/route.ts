import { z } from "zod";
import { PART_SIZE, isMultipart } from "@studio/core/storage";
import { resolveLink } from "@/lib/contributor";
import { fail, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { store } from "@/lib/storage";

const Body = z.object({ uploadId: z.string().min(1).max(1024), partNumbers: z.array(z.number().int().min(1).max(10_000)).max(50) });

/**
 * Signed URLs for the next parts of an R2 upload, plus the parts already stored, so an upload
 * picks up where it stopped. URLs last 15 minutes and only name this media row's own object.
 */
export async function POST(req: Request, { params }: { params: Promise<{ token: string; mediaId: string }> }) {
  const p = await params;
  const ctx = await resolveLink(p.token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail("That upload request was not understood.");
  const st = store();
  if (!isMultipart(st)) return fail("Uploads in parts aren't used here.", 400);
  const { data: m } = await adminClient().from("media").select("id, storage_path, status, size_bytes").eq("id", p.mediaId).eq("story_id", ctx.storyId).maybeSingle();
  if (!m) return fail("Upload not found.", 404);
  if (m.status !== "uploading") return json({ alreadyComplete: true });
  const maxPart = Math.max(1, Math.ceil(Number(m.size_bytes ?? 0) / PART_SIZE));
  if (parsed.data.partNumbers.some((n) => n > maxPart)) return fail("That part isn't part of this file.");
  const done = await st.listParts(m.storage_path, parsed.data.uploadId).catch(() => null);
  if (!done) return fail("This upload can't be continued. Please add the file again.", 410);
  const doneSet = new Set(done.map((d) => d.partNumber));
  const urls = await st.signParts(m.storage_path, parsed.data.uploadId, parsed.data.partNumbers.filter((n) => !doneSet.has(n)), 900);
  return json({ urls, done: [...doneSet] });
}
