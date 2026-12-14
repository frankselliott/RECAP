/**
 * Heartbeat and notification email. Both run inside the worker's polling loop.
 * Email goes through Resend's HTTP API when RESEND_API_KEY and NOTIFY_FROM are set;
 * otherwise notifications stay in the app only and are marked "not-configured".
 */
import type { SupabaseClient } from "@supabase/supabase-js";

let lastBeat = 0;
export async function heartbeat(sb: SupabaseClient, workerId: string, force = false) {
  if (!force && Date.now() - lastBeat < 30_000) return;
  lastBeat = Date.now();
  await sb.from("worker_heartbeats").upsert({ worker_id: workerId, seen_at: new Date().toISOString() }, { onConflict: "worker_id" });
  // Keep the table small: forget workers silent for a day.
  await sb.from("worker_heartbeats").delete().lt("seen_at", new Date(Date.now() - 86400_000).toISOString());
}

const INTRO: Record<string, string> = {
  "first-cut-ready": "A first cut is ready to watch and review.",
  "needs-attention": "A story needs your attention.",
  "awaiting-association": "A film is ready for the association's sign-off.",
  approved: "A film has been signed off.",
  packaged: "The publication package is ready to download.",
};

let lastMail = 0;
export async function sendPendingEmails(sb: SupabaseClient, env = process.env, fetchImpl: typeof fetch = fetch): Promise<number> {
  if (Date.now() - lastMail < 15_000) return 0;
  lastMail = Date.now();
  const { data: pending } = await sb.from("notifications").select("id, kind, title, story_id, stories(association_id, next_action, associations(reviewer_emails))").eq("email_status", "pending").order("created_at").limit(20);
  if (!pending?.length) return 0;
  const configured = !!(env.RESEND_API_KEY && env.NOTIFY_FROM);
  if (!configured) {
    await sb.from("notifications").update({ email_status: "not-configured" }).in("id", pending.map((n) => n.id));
    return 0;
  }
  // RECAP editors get everything; an association's reviewer contacts get "ready for your sign-off".
  const { data: eds } = await sb.from("memberships").select("user_id, roles").is("association_id", null);
  const editorEmails = (await Promise.all((eds ?? []).filter((r) => (r.roles as string[]).includes("recap_editor")).map(async (r) => (await sb.auth.admin.getUserById(r.user_id)).data.user?.email))).filter((e): e is string => !!e);
  const app = (env.APP_URL ?? "").replace(/\/$/, "");
  let sent = 0;
  for (const n of pending) {
    const st = n.stories as unknown as { next_action: string | null; associations: { reviewer_emails: string[] | null } | null } | null;
    const to = [...new Set([...editorEmails, ...(n.kind === "awaiting-association" ? st?.associations?.reviewer_emails ?? [] : [])])];
    if (!to.length) {
      await sb.from("notifications").update({ email_status: "not-configured" }).eq("id", n.id);
      continue;
    }
    const link = `${app}/stories/${n.story_id}${n.kind === "first-cut-ready" || n.kind === "awaiting-association" ? "/review" : ""}`;
    const text = [INTRO[n.kind] ?? "", st?.next_action ? `Next: ${st.next_action}` : "", "", link, "", "Story Studio"].join("\n");
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.NOTIFY_FROM, to, subject: n.title, text }),
    }).catch(() => null);
    const ok = !!res?.ok;
    await sb.from("notifications").update({ email_status: ok ? "sent" : "failed", ...(ok ? { emailed_at: new Date().toISOString() } : {}) }).eq("id", n.id);
    if (ok) sent++;
    else console.error(`[worker] notification email failed (${res?.status ?? "network"})`);
  }
  return sent;
}
