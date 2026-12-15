import { resolveLink } from "@/lib/contributor";
import { fail, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { store } from "@/lib/storage";
import { isMultipart } from "@studio/core/storage";

/** Confirm the file actually landed in storage, then queue its automatic check. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string; mediaId: string }> }) {
  const p = await params;
  const ctx = await resolveLink(p.token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  const sb = adminClient();
  const { data: m } = await sb.from("media").select("id, storage_path, size_bytes, status").eq("id", p.mediaId).eq("story_id", ctx.storyId).maybeSingle();
  if (!m) return fail("Upload not found.", 404);
  if (m.status !== "uploading") return json({ status: m.status });
  const st = store();
  const { uploadId } = (await req.json().catch(() => ({}))) as { uploadId?: unknown };
  let obj: { size: number } | null = null;
  if (isMultipart(st) && typeof uploadId === "string" && uploadId.length < 1024) {
    // Join the parts only once every byte is there; the key comes from the database, never the client.
    const parts = await st.listParts(m.storage_path, uploadId).catch(() => []);
    const have = parts.reduce((t, p) => t + p.size, 0);
    if (m.size_bytes && have === m.size_bytes) obj = await st.complete(m.storage_path, uploadId).catch(() => null);
  } else {
    obj = await st.head(m.storage_path);
  }
  const size = obj?.size;
  if (!obj || (m.size_bytes && size !== m.size_bytes)) return fail("The file has not finished uploading yet. Keep this page open and it will continue.", 409);
  await sb.from("media").update({ status: "uploaded", updated_at: new Date().toISOString() }).eq("id", m.id);
  await sb.from("jobs").insert({ kind: "check-media", story_id: ctx.storyId, dedupe_key: `check-media:${m.id}`, payload: { mediaId: m.id } });
  // New material after submission reopens the assignment for this version.
  return json({ status: "uploaded" });
}
