import { resolveLink } from "@/lib/contributor";
import { env } from "@/lib/env";
import { fail, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";

/** Fresh signature for resuming an interrupted upload (signatures are short-lived). */
export async function POST(_req: Request, { params }: { params: Promise<{ token: string; mediaId: string }> }) {
  const p = await params;
  const ctx = await resolveLink(p.token);
  if (!ctx) return fail("This link has expired or is no longer active.", 404);
  const sb = adminClient();
  const { data: m } = await sb.from("media").select("id, storage_path, status").eq("id", p.mediaId).eq("story_id", ctx.storyId).maybeSingle();
  if (!m) return fail("Upload not found.", 404);
  if (m.status !== "uploading") return json({ alreadyComplete: true });
  const signed = await sb.storage.from("media").createSignedUploadUrl(m.storage_path, { upsert: true });
  if (signed.error) return fail("Could not resume the upload. Please try again.", 500);
  return json({ upload: { kind: "tus", endpoint: `${env.supabaseUrl}/storage/v1/upload/resumable/sign`, signature: signed.data.token, bucket: "media", objectName: m.storage_path, anonKey: env.supabaseAnonKey } });
}
