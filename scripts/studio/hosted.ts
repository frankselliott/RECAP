/**
 * Hosted Supabase helpers. Reads the hosted profile (.env.hosted.local via the npm scripts).
 * Prints no key values.
 *
 *   npm run hosted -- check                      buckets private, anonymous access blocked, editors listed
 *   npm run hosted -- demo-story <editor-id>     one fictional association + story + contributor link
 *                                                 (creates no users; for the upload smoke test)
 *   npm run hosted -- jobs [story-id]             is a worker processing this project? queued / stuck jobs
 *   npm run hosted -- duplicates                  lists stories that look like repeats of one another (read-only)
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { createDemoStory, DEMO_ASSOCIATIONS, ensureAssociation } from "./seed.ts";

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !secret || !publishable) throw new Error("Set SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY (see .env.hosted.example).");
const host = new URL(url).host;
const sb = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const anon = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
const [cmd, arg] = process.argv.slice(2);

if (cmd === "check") {
  console.log(`Project ${host}; secret key ${secret.startsWith("sb_secret_") ? "new format" : "legacy format"}, publishable key ${publishable.startsWith("sb_publishable_") ? "new format" : "legacy format"}.`);
  const { data: buckets, error } = await sb.storage.listBuckets();
  if (error) throw new Error(`storage: ${error.message}`);
  const media = buckets.find((b) => b.id === "media");
  assert.ok(media, "bucket 'media' missing: run `npx supabase db push --remote`");
  assert.equal(media.public, false, "bucket 'media' must be private");
  console.log(`✓ buckets: ${buckets.map((b) => `${b.id} (${b.public ? "PUBLIC" : "private"})`).join(", ")}`);
  for (const t of ["stories", "media", "associations", "memberships", "renders", "jobs", "canva_connections"]) {
    const { error: te } = await sb.from(t).select("*", { head: true, count: "exact" });
    assert.ok(!te, `table ${t}: ${te?.message} (run \`npx supabase db push --remote\`)`);
    const { data: leaked } = await anon.from(t).select("*").limit(1);
    assert.ok(!leaked?.length, `table ${t} is readable without signing in`);
  }
  console.log("✓ tables present; none readable without signing in");
  const { data: objs } = await anon.storage.from("media").list("", { limit: 1 });
  assert.ok(!objs?.length, "storage readable without signing in");
  console.log("✓ storage not listable without signing in");
  const { data: eds } = await sb.from("memberships").select("user_id, roles").is("association_id", null);
  const editors = (eds ?? []).filter((r) => (r.roles as string[]).includes("recap_editor"));
  const names = await Promise.all(editors.map(async (e) => (await sb.auth.admin.getUserById(e.user_id)).data.user?.email ?? e.user_id));
  console.log(editors.length ? `✓ RECAP editors: ${[...new Set(names)].join(", ")}` : "! no RECAP editor yet: run `npm run grant-editor:hosted -- <user-id>`");
} else if (cmd === "demo-story") {
  assert.ok(arg && /^[0-9a-f-]{36}$/i.test(arg), "usage: demo-story <editor-user-id>");
  const { data: u } = await sb.auth.admin.getUserById(arg);
  assert.ok(u.user, `no auth user ${arg} on ${host}`);
  const a = await ensureAssociation(sb, DEMO_ASSOCIATIONS[0]!, arg, resolve("fixtures/media"));
  const s = await createDemoStory(sb, a, arg, {}, 2, "Illustrative: hosted upload smoke test");
  console.log(`Fictional association and story created on ${host}.`);
  console.log(`Contributor link (expires in 2 days): ${process.env.APP_URL ?? "http://127.0.0.1:3000"}/c/${s.token}`);
} else if (cmd === "jobs") {
  // Answers "why was my upload never checked?" without guessing: a job nobody claimed means no worker
  // is polling this project; a claimed job that failed shows its error.
  let q = sb.from("jobs").select("id, kind, status, attempts, created_at, locked_at, locked_by, last_error, story_id").order("created_at", { ascending: false }).limit(20);
  if (arg) q = q.eq("story_id", arg);
  const { data: jobs, error } = await q;
  if (error) throw new Error(`jobs: ${error.message}`);
  if (!jobs.length) console.log(arg ? `No jobs for story ${arg}: the upload was never completed, so no check was queued.` : "No jobs yet.");
  const ago = (t: string) => `${Math.round((Date.now() - Date.parse(t)) / 60000)} min ago`;
  for (const j of jobs) console.log(`${j.kind.padEnd(11)} ${j.status.padEnd(8)} queued ${ago(j.created_at)} · attempts ${j.attempts}${j.locked_by ? ` · claimed by ${j.locked_by}` : ""}${j.last_error ? ` · ${String(j.last_error).slice(0, 160)}` : ""}`);
  const claimedEver = jobs.some((j) => j.attempts > 0 || j.locked_by);
  const waiting = jobs.filter((j) => j.status === "queued" && Date.now() - Date.parse(j.created_at) > 5 * 60000);
  if (waiting.length && !claimedEver) console.log(`! ${waiting.length} job(s) have waited over 5 minutes and none was ever claimed: no worker is polling ${host}. Deploy the worker (docs/DEPLOYMENT.md, Worker on Railway).`);
  else if (waiting.length) console.log(`! ${waiting.length} job(s) waiting over 5 minutes: check the worker's logs.`);
  else if (jobs.length) console.log("✓ no job has waited more than 5 minutes");
} else if (cmd === "duplicates") {
  // Read-only. Groups stories with the same association, due date and near-identical title; deletes nothing.
  const { data, error } = await sb.from("stories").select("id, title, status, due_date, created_at, association_id, associations(name)").order("created_at");
  if (error) throw new Error(`stories: ${error.message}`);
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2).sort().join(" ");
  const groups = new Map<string, typeof data>();
  for (const s of data) {
    const k = `${s.association_id}|${s.due_date}|${norm(s.title)}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  let n = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    n += g.length - 1;
    const a = g[0]!;
    console.log(`\n${g.length} × "${a.title}" · ${(a.associations as unknown as { name: string } | null)?.name} · due ${a.due_date}`);
    g.forEach((s, i) => console.log(`  ${i === 0 ? "keep?" : "dup  "} ${s.id}  ${s.status.padEnd(14)} created ${s.created_at.slice(0, 16).replace("T", " ")}`));
  }
  const tests = data.filter((s) => /^illustrative: ux test story/i.test(s.title));
  for (const s of tests) console.log(`\nTest story: ${s.id}  "${s.title}"`);
  console.log(n ? `\n${n} likely duplicate(s). Nothing was deleted.` : "\nNo duplicates found.");
} else {
  console.log("usage: check | demo-story <editor-user-id> | jobs [story-id] | duplicates");
}
