import "server-only";
import { adminClient } from "./supabase/admin";
import { assessReadiness } from "@studio/core";
import type { LinkContext } from "./contributor";

/** Everything the contributor screen needs, scoped to the link's story only. */
export async function loadAssignment(ctx: LinkContext) {
  const sb = adminClient();
  const { data: story } = await sb.from("stories").select("id, title, format, capture_method, request, illustrative, association_id, music_url").eq("id", ctx.storyId).single();
  const { data: assoc } = await sb.from("associations").select("name, illustrative").eq("id", ctx.associationId).single();
  const { data: brand } = await sb.from("brand_profiles").select("profile, version").eq("association_id", ctx.associationId).not("confirmed_at", "is", null).order("version", { ascending: false }).limit(1).maybeSingle();
  const { data: brief } = await sb.from("briefs").select("id, content").eq("story_id", ctx.storyId).not("approved_at", "is", null).order("version", { ascending: false }).limit(1).single();
  const { data: reqs } = await sb.from("shot_requirements").select("id, key, shot_type, status, what_to_film, editorial_purpose, supports_question_ids, waived_reason, position").eq("brief_id", brief!.id).order("position");
  const { data: media } = await sb.from("media").select("id, original_name, size_bytes, role, status, check_report, comment, description, created_at").eq("story_id", ctx.storyId).neq("status", "replaced").order("created_at");
  const { data: links } = await sb.from("media_requirements").select("media_id, requirement_id").in("requirement_id", (reqs ?? []).map((r) => r.id));
  const readiness = await assessReadiness(sb, ctx.storyId);
  const { data: lastJob } = await sb.from("jobs").select("status, result, updated_at").eq("story_id", ctx.storyId).eq("kind", "first-cut").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const { data: linkRow } = await sb.from("contributor_links").select("label").eq("id", ctx.linkId).maybeSingle();
  // Someone delivering footage that already exists (an editor, or a story set up that way) gets the bulk upload first.
  const haveFootage = story!.capture_method === "existing-material" || linkRow?.label === "Editor upload";
  return { haveFootage, story: story!, association: assoc!, brand: brand?.profile ?? null, brief: brief!, requirements: reqs ?? [], media: media ?? [], links: links ?? [], readiness, lastJob, link: ctx };
}
export type Assignment = Awaited<ReturnType<typeof loadAssignment>>;
