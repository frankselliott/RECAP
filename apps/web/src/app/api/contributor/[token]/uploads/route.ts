import { z } from "zod";
import { resolveLink } from "@/lib/contributor";
import { env, fmtBytes } from "@/lib/env";
import { fail, json } from "@/lib/http";
import { adminClient } from "@/lib/supabase/admin";
import { store } from "@/lib/storage";
import { PART_SIZE, isMultipart } from "@studio/core/storage";

const Body = z.object({
  name: z.string().min(1).max(200),
  size: z.number().int().positive(),
  mime: z.string().max(100).default(""),
  requirementIds: z.array(z.string().uuid()).max(20).default([]),
  role: z.enum(["interview", "supporting", "document", "voiceover", "music"]).optional(),
  comment: z.string().max(1000).optional(),
  /** Voiceover: which line of the brief's script this recording is. */
  part: z.enum(["opening", "closing"]).optional(),
  /** Music: the uploader confirms they may use it. */
  rightsConfirmed: z.boolean().optional(),
});
const SOUND = /\.(m4a|mp3|wav|aac)$/i;

const tooBig = (max: number) => `This file is larger than the ${fmtBytes(max)} limit. Please send a shorter clip or ask your coordinator.`;

const ALLOWED = /\.(mp4|mov|m4v|mkv|webm|3gp|jpg|jpeg|png|heic|pdf|m4a|mp3|wav|aac)$/i;

/** Register an upload and return a short-lived signed, resumable (TUS) upload target. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const ctx = await resolveLink((await params).token);
  if (!ctx) return fail("This link has expired or is no longer active. Ask your coordinator for a new one.", 404);
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail("That upload request was not understood.");
  const b = parsed.data;
  if (!ALLOWED.test(b.name)) return fail("This type of file is not supported. Please upload video (MP4 or MOV), photos, audio or PDF.");
  if (b.size > env.maxUploadBytes) return fail(tooBig(env.maxUploadBytes), 413);
  const sound = b.role === "voiceover" || b.role === "music";
  if (sound && !SOUND.test(b.name)) return fail("Please upload the recording as an audio file (M4A, MP3, WAV or AAC).");
  if (sound && b.requirementIds.length) return fail("That upload request was not understood.");
  if (b.role === "music" && !b.rightsConfirmed) return fail("Please confirm you have the right to use this music.");
  const sb = adminClient();
  const { count } = await sb.from("media").select("id", { count: "exact", head: true }).eq("story_id", ctx.storyId);
  if ((count ?? 0) >= env.maxFilesPerStory) return fail("This assignment has reached its file limit. Ask your coordinator.", 429);

  // Requirements must belong to this story (never trust ids from the client).
  if (b.requirementIds.length) {
    const { data: owned } = await sb.from("shot_requirements").select("id").eq("story_id", ctx.storyId).in("id", b.requirementIds);
    if ((owned ?? []).length !== b.requirementIds.length) return fail("That shot is not part of this assignment.");
  }
  const role = b.role ?? (b.requirementIds.length ? undefined : "supporting");
  const safeName = b.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-120);
  const { data: m, error } = await sb
    .from("media")
    .insert({ story_id: ctx.storyId, association_id: ctx.associationId, link_id: ctx.linkId, storage_path: `pending/${crypto.randomUUID()}`, original_name: b.name, size_bytes: b.size, mime: b.mime, role: role ?? "supporting", comment: b.comment, uploaded_by: "contributor-link", ...(b.role === "voiceover" ? { description: `Voiceover: ${b.part ?? "opening"}` } : {}), ...(b.role === "music" ? { description: "Music: the uploader confirmed they have the right to use it" } : {}) })
    .select("id")
    .single();
  if (error || !m) return fail("Could not start the upload. Please try again.", 500);
  const objectName = `${ctx.associationId}/${ctx.storyId}/${m.id}/${safeName}`;
  await sb.from("media").update({ storage_path: objectName }).eq("id", m.id);
  if (b.requirementIds.length) await sb.from("media_requirements").insert(b.requirementIds.map((r) => ({ media_id: m.id, requirement_id: r })));
  // Interview shots imply the interview role.
  if (!b.role && b.requirementIds.length) {
    const { data: rs } = await sb.from("shot_requirements").select("shot_type").in("id", b.requirementIds);
    if ((rs ?? []).some((r) => r.shot_type.includes("interview"))) await sb.from("media").update({ role: "interview" }).eq("id", m.id);
  }
  const st = store();
  if (isMultipart(st)) {
    // R2: the phone sends the file in parts, each to its own short-lived signed URL (see ./[mediaId]/parts).
    const uploadId = await st.start(objectName, b.mime).catch(() => null);
    if (!uploadId) return fail("Could not prepare the upload. Please try again.", 500);
    return json({ mediaId: m.id, upload: { kind: "parts", uploadId, partSize: PART_SIZE } }, 201);
  }
  const signed = await sb.storage.from("media").createSignedUploadUrl(objectName);
  if (signed.error) return fail("Could not prepare the upload. Please try again.", 500);
  return json({ mediaId: m.id, upload: { kind: "tus", endpoint: `${env.supabaseUrl}/storage/v1/upload/resumable/sign`, signature: signed.data.token, bucket: "media", objectName, anonKey: env.supabaseAnonKey } }, 201);
}
