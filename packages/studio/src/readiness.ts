import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface RequirementState {
  id: string;
  key: string;
  shotType: string;
  status: "essential" | "helpful" | "optional";
  whatToFilm: string;
  satisfied: boolean;
  waived: boolean;
  mediaIds: string[];
}

export interface Readiness {
  /** Every essential requirement has usable (or still-checking) material, or was waived. */
  technicallyComplete: boolean;
  missingEssential: RequirementState[];
  pendingChecks: number;
  requirements: RequirementState[];
  /** Hash of the usable media set; one first cut per version. */
  mediaVersion: string;
}

/** Assess an assignment. Optional and helpful shots never block. */
export async function assessReadiness(sb: SupabaseClient, storyId: string): Promise<Readiness> {
  const { data: story } = await sb.from("stories").select("id").eq("id", storyId).single();
  if (!story) throw new Error("story not found");
  const { data: brief } = await sb.from("briefs").select("id").eq("story_id", storyId).not("approved_at", "is", null).order("version", { ascending: false }).limit(1).single();
  const { data: reqs } = await sb.from("shot_requirements").select("id, key, shot_type, status, what_to_film, waived_reason, position").eq("brief_id", brief!.id).order("position");
  const { data: media } = await sb.from("media").select("id, status, size_bytes, storage_path, role").eq("story_id", storyId).neq("status", "replaced");
  const { data: links } = await sb.from("media_requirements").select("media_id, requirement_id").in("requirement_id", (reqs ?? []).map((r) => r.id));
  const usable = new Map((media ?? []).filter((m) => m.status !== "unusable" && m.status !== "uploading").map((m) => [m.id, m]));
  const requirements: RequirementState[] = (reqs ?? []).map((r) => {
    const mediaIds = (links ?? []).filter((l) => l.requirement_id === r.id && usable.has(l.media_id)).map((l) => l.media_id);
    return { id: r.id, key: r.key, shotType: r.shot_type, status: r.status, whatToFilm: r.what_to_film, waived: !!r.waived_reason, mediaIds, satisfied: mediaIds.length > 0 || !!r.waived_reason };
  });
  const missingEssential = requirements.filter((r) => r.status === "essential" && !r.satisfied);
  const pendingChecks = [...usable.values()].filter((m) => m.status === "uploaded" || m.status === "checking").length;
  const mediaVersion = createHash("sha256")
    .update([...usable.values()].map((m) => `${m.id}:${m.size_bytes}`).sort().join("|"))
    .update(requirements.map((r) => `${r.id}:${r.mediaIds.sort().join(",")}:${r.waived}`).join("|"))
    .digest("hex")
    .slice(0, 16);
  return { technicallyComplete: missingEssential.length === 0, missingEssential, pendingChecks, requirements, mediaVersion };
}

/**
 * Idempotent production trigger: one first-cut job per (story, submitted media version).
 * Returns false when a job for this exact material already exists.
 */
export async function enqueueFirstCut(sb: SupabaseClient, storyId: string, mediaVersion: string): Promise<boolean> {
  const { error } = await sb.from("jobs").insert({ kind: "first-cut", story_id: storyId, dedupe_key: `first-cut:${storyId}:${mediaVersion}`, payload: { mediaVersion } });
  if (error && error.code === "23505") return false;
  if (error) throw error;
  await sb.from("stories").update({ status: "first-cut-running", next_action: "First cut in production", updated_at: new Date().toISOString() }).eq("id", storyId);
  return true;
}
