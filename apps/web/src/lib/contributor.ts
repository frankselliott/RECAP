import "server-only";
import { adminClient } from "./supabase/admin";
import { hashToken, looksLikeToken } from "./tokens";

export interface LinkContext {
  linkId: string;
  storyId: string;
  associationId: string;
  submittedAt: string | null;
  consentAt: string | null;
  submissionVersion: number;
}

/**
 * Resolve a contributor token to exactly one story. Everything a contributor
 * can do is scoped to the returned story; expired or revoked links resolve to null.
 */
export async function resolveLink(token: string): Promise<LinkContext | null> {
  if (!looksLikeToken(token)) return null;
  const sb = adminClient();
  const { data } = await sb
    .from("contributor_links")
    .select("id, story_id, expires_at, revoked_at, submitted_at, processing_consent_at, submission_version, stories!inner(association_id)")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  if (!data || data.revoked_at || new Date(data.expires_at) < new Date()) return null;
  const story = data.stories as unknown as { association_id: string };
  return {
    linkId: data.id,
    storyId: data.story_id,
    associationId: story.association_id,
    submittedAt: data.submitted_at,
    consentAt: data.processing_consent_at,
    submissionVersion: data.submission_version,
  };
}
