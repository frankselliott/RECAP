import "server-only";
import { adminClient } from "./supabase/admin";

export interface ProcessingStatus { online: boolean; lastSeen: string | null; queued: number; oldestQueuedMin: number | null }

/** Is a worker polling this project? Online if one checked in within 3 minutes or is mid-job. */
export async function processingStatus(): Promise<ProcessingStatus> {
  const sb = adminClient();
  const [{ data: beat }, { data: running }, { data: queued }] = await Promise.all([
    sb.from("worker_heartbeats").select("seen_at").order("seen_at", { ascending: false }).limit(1).maybeSingle(),
    sb.from("jobs").select("id").eq("status", "running").gt("locked_at", new Date(Date.now() - 30 * 60000).toISOString()).limit(1),
    sb.from("jobs").select("created_at").eq("status", "queued").lte("run_after", new Date().toISOString()).order("created_at").limit(50),
  ]);
  const lastSeen = beat?.seen_at ?? null;
  const online = (!!lastSeen && Date.now() - Date.parse(lastSeen) < 3 * 60000) || !!running?.length;
  const oldest = queued?.[0]?.created_at;
  return { online, lastSeen, queued: queued?.length ?? 0, oldestQueuedMin: oldest ? Math.round((Date.now() - Date.parse(oldest)) / 60000) : null };
}
