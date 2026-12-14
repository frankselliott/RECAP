/**
 * Hosted Supabase helpers. Reads the hosted profile (.env.hosted.local via the npm scripts).
 * Prints no key values.
 *
 *   npm run hosted -- check                      buckets private, anonymous access blocked, editors listed
 *   npm run hosted -- demo-story <editor-id>     one fictional association + story + contributor link
 *                                                 (creates no users; for the upload smoke test)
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
} else {
  console.log("usage: check | demo-story <editor-user-id>");
}
