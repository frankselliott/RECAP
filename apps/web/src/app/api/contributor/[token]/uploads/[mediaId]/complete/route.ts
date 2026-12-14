import { resolveLink } from "@/lib/contributor";
import { fail, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";

/** Confirm the file actually landed in storage, then queue its automatic check. */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string; mediaId: string }> }) {
  const p = await params;
  const ctx = await resolveLink(p.token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  const sb = adminClient();
  const { data: m } = await sb.from("media").select("id, storage_path, size_bytes, status").eq("id", p.mediaId).eq("story_id", ctx.storyId).maybeSingle();
  if (!m) return fail("Upload not found.", 404);
  if (m.status !== "uploading") return json({ status: m.status });
  const dir = m.storage_path.split("/").slice(0, -1).join("/");
  const name = m.storage_path.split("/").pop()!;
  const { data: objs } = await sb.storage.from("media").list(dir, { search: name });
  const obj = objs?.find((o) => o.name === name);
  const size = (obj?.metadata as { size?: number } | undefined)?.size;
  if (!obj || (m.size_bytes && size !== m.size_bytes)) return fail("The file has not finished uploading yet. Keep this page open and it will continue.", 409);
  await sb.from("media").update({ status: "uploaded", updated_at: new Date().toISOString() }).eq("id", m.id);
  await sb.from("jobs").insert({ kind: "check-media", story_id: ctx.storyId, dedupe_key: `check-media:${m.id}`, payload: { mediaId: m.id } });
  // New material after submission reopens the assignment for this version.
  return json({ status: "uploaded" });
}
