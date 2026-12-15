/**
 * Media worker: a separate long-running process (containerised in production)
 * that claims jobs from the database queue. Jobs survive browser sessions and
 * web requests; failures are retried with backoff up to max_attempts, then
 * recorded with a plain reason. A crashed worker's job is reclaimed after its
 * lock expires.
 */
import { hostname } from "node:os";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { BrandProfile } from "@studio/engine";
import { RetryLater, checkMediaJob, firstCutJob, packageJob, type WorkerConfig } from "./jobs.js";
import { canvaJob } from "./canva-job.js";
import { reviseJob } from "./revise-job.js";
import { heartbeat, sendPendingEmails } from "./notify.js";

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!key) throw new Error("SUPABASE_SECRET_KEY (or the legacy SUPABASE_SERVICE_ROLE_KEY) is required");
const sb = createClient(url, key, { auth: { persistSession: false } });
const workerId = `${hostname()}-${process.pid}`;

const neutral: BrandProfile = {
  id: "neutral",
  version: 1,
  associationId: "unset",
  displayName: "Unbranded first cut",
  colours: { primary: "#1F2A2E", accent: "#B8862B", text: "#FFFFFF", background: "#1F2A2E" },
  typography: { headingFont: "Inter", bodyFont: "Inter", scriptFallbackFont: "Noto Sans Bengali" },
  lowerThird: { style: "bar", position: "bottom-left" },
  captions: { style: "boxed", maxCharsPerLine: 38, maxLines: 2 },
  endCard: { durationSec: 3, showLogo: false },
  approvedTerminology: {},
};
const cfg: WorkerConfig = { workDir: resolve(process.env.WORKER_DIR ?? ".worker"), fallbackBrand: neutral };

type Job = { id: string; kind: string; story_id: string; payload: Record<string, unknown>; attempts: number; max_attempts: number };

/**
 * Optional daily ceiling on the jobs that cost money (transcription, planning, rendering).
 * Set WORKER_DAILY_CUT_CAP when the web app is open to the public; past it, jobs wait for the next UTC day.
 */
const dailyCap = Number(process.env.WORKER_DAILY_CUT_CAP ?? 0);
const COSTLY = ["first-cut", "revise"];
async function overDailyCap(kind: string): Promise<number | null> {
  if (!dailyCap || !COSTLY.includes(kind)) return null;
  const midnight = new Date();
  midnight.setUTCHours(0, 0, 0, 0);
  const { count } = await sb.from("jobs").select("id", { count: "exact", head: true }).in("kind", COSTLY).eq("status", "done").gte("updated_at", midnight.toISOString());
  if ((count ?? 0) < dailyCap) return null;
  return Math.ceil((midnight.getTime() + 86_400_000 - Date.now()) / 1000) + 60;
}

async function runOne(): Promise<boolean> {
  const { data, error } = await sb.rpc("claim_job", { worker: workerId, lock_seconds: 1800 });
  if (error) throw error;
  const job = (data as Job[] | null)?.[0];
  if (!job) return false;
  await heartbeat(sb, workerId, true);
  const started = Date.now();
  console.log(`[worker] ${job.kind} ${job.id} attempt ${job.attempts}`);
  try {
    const wait = await overDailyCap(job.kind);
    if (wait !== null) {
      if (job.kind === "first-cut") await sb.from("stories").update({ next_action: "Today's limit on first cuts is reached. This one starts after midnight UTC." }).eq("id", job.story_id);
      throw new RetryLater(wait, `daily limit of ${dailyCap} first cuts and revisions reached`);
    }
    const result =
      job.kind === "check-media"
        ? await checkMediaJob(sb, cfg, job.payload as { mediaId: string })
        : job.kind === "revise"
          ? await reviseJob(sb, cfg, job as unknown as Parameters<typeof reviseJob>[2])
          : job.kind === "canva"
          ? await canvaJob(sb, cfg, job as unknown as Parameters<typeof canvaJob>[2])
          : job.kind === "package"
          ? await packageJob(sb, cfg, job as unknown as Parameters<typeof packageJob>[2])
          : await firstCutJob(sb, cfg, job as unknown as Parameters<typeof firstCutJob>[2]);
    await sb.from("jobs").update({ status: "done", result: { ...result, elapsedMs: Date.now() - started }, locked_at: null, updated_at: new Date().toISOString() }).eq("id", job.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (e instanceof RetryLater) {
      // Waiting on other work is not a failed attempt.
      await sb.from("jobs").update({ status: "queued", attempts: job.attempts - 1, run_after: new Date(Date.now() + e.delaySec * 1000).toISOString(), last_error: msg, locked_at: null }).eq("id", job.id);
    } else if (job.attempts < job.max_attempts) {
      await sb.from("jobs").update({ status: "queued", run_after: new Date(Date.now() + 30_000 * 2 ** job.attempts).toISOString(), last_error: msg, locked_at: null }).eq("id", job.id);
    } else {
      await sb.from("jobs").update({ status: "failed", last_error: msg, locked_at: null }).eq("id", job.id);
      if (job.kind === "first-cut") await sb.from("stories").update({ status: "failed", next_action: `First cut failed: ${msg.slice(0, 200)}` }).eq("id", job.story_id);
      if (job.kind === "check-media") await sb.from("media").update({ status: "unusable", check_report: { usable: false, findings: [{ code: "check-failed", severity: "failure", message: "This file could not be checked.", advice: "Try uploading it again, or export it as MP4." }] } }).eq("id", (job.payload as { mediaId: string }).mediaId);
    }
    console.error(`[worker] ${job.kind} ${job.id} failed: ${msg}`);
  }
  return true;
}

export async function drain(): Promise<number> {
  let n = 0;
  while (await runOne()) n++;
  return n;
}

if (process.argv.includes("--once")) {
  const n = await drain();
  console.log(`[worker] processed ${n} job(s)`);
} else {
  console.log(`[worker] ${workerId} polling ${url}`);
  for (;;) {
    await heartbeat(sb, workerId).catch((e) => console.error("[worker] heartbeat", e));
    await sendPendingEmails(sb).catch((e) => console.error("[worker] notifications", e));
    const did = await runOne().catch((e) => (console.error(e), false));
    if (!did) await new Promise((r) => setTimeout(r, Number(process.env.WORKER_POLL_MS ?? 2000)));
  }
}
