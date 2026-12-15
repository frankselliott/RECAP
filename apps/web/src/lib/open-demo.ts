import { redirect } from "next/navigation";
import { env } from "./env";
import { adminClient } from "./supabase/admin";

/**
 * Limits for the open demo, where anyone with the link acts as the shared demo account.
 * Each check is server side, so hiding a button is never the only protection.
 */
/** Stop a settings change in the open demo and send the visitor back with an error code the page explains. */
export function refuseInOpenDemo(backTo: string, errorCode: string): void {
  if (env.openDemo) redirect(`${backTo}${backTo.includes("?") ? "&" : "?"}error=${encodeURIComponent(errorCode)}`);
}

/** True once today's (UTC) new-story allowance for the open demo is used up. */
export async function openDemoStoryCapReached(): Promise<boolean> {
  if (!env.openDemo) return false;
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { count } = await adminClient().from("stories").select("id", { count: "exact", head: true }).gte("created_at", since.toISOString());
  return (count ?? 0) >= env.openDemoStoriesPerDay;
}
