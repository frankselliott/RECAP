import "server-only";
import type { Actor } from "@studio/core";
import { adminClient } from "./supabase/admin";
import { hashToken, looksLikeToken } from "./tokens";

/** Roles come from the memberships table, read server-side with the service role. */
export async function actorFor(user: { id: string; email?: string | null }): Promise<Actor> {
  const { data } = await adminClient().from("memberships").select("association_id, roles").eq("user_id", user.id);
  const rows = data ?? [];
  return {
    userId: user.id,
    label: user.email ?? "Reviewer",
    recapEditor: rows.some((r) => r.association_id === null && r.roles.includes("recap_editor")),
    reviewerFor: rows.filter((r) => r.association_id && r.roles.includes("association_reviewer")).map((r) => r.association_id as string),
  };
}

export interface ReviewLinkContext {
  linkId: string;
  storyId: string;
  renderId: string;
  organisation: string;
}

/** Featured-organisation review link: one render, expiring, revocable, no account needed. */
export async function resolveReviewLink(token: string): Promise<ReviewLinkContext | null> {
  if (!looksLikeToken(token)) return null;
  const { data } = await adminClient().from("review_links").select("id, story_id, render_id, organisation, expires_at, revoked_at").eq("token_hash", hashToken(token)).maybeSingle();
  if (!data || data.revoked_at || new Date(data.expires_at) < new Date()) return null;
  return { linkId: data.id, storyId: data.story_id, renderId: data.render_id, organisation: data.organisation };
}

/** Short-lived signed URLs for private files (never public links). */
export async function signed(paths: string[], seconds = 900): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data } = await adminClient().storage.from("media").createSignedUrls(paths, seconds);
  return Object.fromEntries((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path as string, d.signedUrl as string]));
}

export const fmtTime = (s: number | null | undefined) => (s == null ? "" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
/** "1:23", "83" or "" → seconds or null. */
export function parseTime(v: FormDataEntryValue | null): number | null {
  const t = String(v ?? "").trim();
  if (!t) return null;
  const m = t.match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  return m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : null;
}
