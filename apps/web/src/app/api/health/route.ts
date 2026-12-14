import { NextResponse } from "next/server";
import { processingStatus } from "@/lib/processing";

export const dynamic = "force-dynamic";

/**
 * For uptime monitors: 200 when the database answers and a worker is polling, 503 otherwise.
 * Reveals no story data, only whether processing is running and how much is waiting.
 */
export async function GET() {
  try {
    const p = await processingStatus();
    const body = { database: "ok", processing: p.online ? "online" : "offline", waitingJobs: p.queued, oldestWaitingMinutes: p.oldestQueuedMin };
    return NextResponse.json(body, { status: p.online ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ database: "unreachable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
